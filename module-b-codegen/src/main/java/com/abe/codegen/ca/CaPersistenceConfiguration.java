package com.abe.codegen.ca;

import com.abe.codegen.ca.entity.User;
import com.abe.codegen.ca.repository.UserRepository;
import org.springframework.boot.autoconfigure.domain.EntityScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.jpa.repository.config.EnableJpaRepositories;

/** 显式指定扫描范围，同时支持 B 独立入口与 D 集成入口。 */
@Configuration(proxyBeanMethods = false)
@EntityScan(basePackageClasses = User.class)
@EnableJpaRepositories(basePackageClasses = UserRepository.class)
public class CaPersistenceConfiguration { }
